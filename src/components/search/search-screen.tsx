"use client";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { createApiClient, apiError } from "@/lib/api-client";
import { formatRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";

type Result = { module: string; kind: string; id: string; title: string; owner: string | null; modified: string | null; glance: Record<string, unknown> };
type Answer = { q: string; total: number; byModule: Record<string, number>; modules: Record<string, string>; results: Result[] };
type Full = Result & { pulled: string; data: Record<string, unknown> };

const api = createApiClient();

/** One box over everything mirrored from Zoho (qualified leads, orders, payments, leads, contacts, quotes…). */
export function SearchScreen() {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [module, setModule] = useState("");
  const [open, setOpen] = useState<Result | null>(null);
  // Search as you type, a moment after the last key, so each word does not cost a request.
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => setModule(""), [q]);

  const found = useQuery({
    queryKey: ["zoho-search", q, module],
    enabled: q.length >= 2,
    queryFn: async () => (await api.get<Answer>("/api/zoho/search", { params: { q, module, limit: 50 } })).data,
    placeholderData: (prev) => prev,
  });
  const chips = useMemo(() => Object.entries(found.data?.byModule ?? {}).sort((a, b) => b[1] - a[1]), [found.data]);

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-5">
      <header className="grid gap-1">
        <h1 className="text-large-title tracking-tight">Search</h1>
        <p className="text-callout text-muted-foreground">Every client, order, payment, lead and call pulled from Zoho, in one place.</p>
      </header>
      <label className="relative block">
        <span className="sr-only">Search Zoho</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Name, phone, city, order no., stage…"
          className="h-12 rounded-full pl-11 text-body"
        />
      </label>

      {q.length >= 2 && chips.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by kind">
          <Chip on={!module} onClick={() => setModule("")} label="All" count={found.data?.total ?? 0} />
          {chips.map(([kind, n]) => (
            <Chip key={kind} on={module === found.data?.modules[kind]} onClick={() => setModule(found.data?.modules[kind] ?? "")} label={kind} count={n} />
          ))}
        </div>
      )}

      {q.length < 2 ? (
        <EmptyState icon={Search} title="Type at least two letters" description="Try a client's name, a mobile number, a city or a Zoho stage." />
      ) : found.isError ? (
        <ErrorState message={apiError(found.error)} onRetry={() => found.refetch()} />
      ) : !found.data ? (
        <SkeletonList rows={6} label="Searching" />
      ) : found.data.results.length === 0 ? (
        <EmptyState title={`Nothing found for “${q}”`} description="Check the spelling, or search a phone number without spaces." />
      ) : (
        <ul className="grid gap-2" aria-label="Results">
          {found.data.results.map((r) => (
            <li key={r.module + r.id}>
              <button
                onClick={() => setOpen(r)}
                className="grid w-full gap-1 rounded-lg border border-border/70 bg-surface px-4 py-3 text-left shadow-1 transition-colors hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="flex items-center gap-2">
                  <Badge tone="sky">{r.kind}</Badge>
                  <span className="truncate text-headline">{r.title}</span>
                  {r.modified && <span className="ml-auto shrink-0 text-caption text-muted-foreground">{formatRelative(r.modified)}</span>}
                </span>
                <span className="flex flex-wrap gap-x-4 gap-y-0.5 text-footnote text-muted-foreground">
                  {r.owner && <span>{r.owner}</span>}
                  {Object.entries(r.glance).map(([k, v]) => (
                    <span key={k}>
                      <span className="sr-only">{label(k)}: </span>
                      {String(v)}
                    </span>
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <RecordSheet result={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function Chip({ on, onClick, label, count }: { on: boolean; onClick: () => void; label: string; count: number }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-footnote font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
        on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface hover:bg-surface-2",
      )}
    >
      {label}
      <span className="tabular opacity-75">{count}</span>
    </button>
  );
}

const label = (k: string) => k.replace(/_/g, " ");

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (Array.isArray(v)) return v.map(show).filter(Boolean).join(", ");
  if (typeof v === "object") return show((v as { name?: unknown }).name ?? (v as { id?: unknown }).id ?? "");
  return String(v);
}

/** The whole Zoho record, empty fields left out, in Zoho's own field names. */
function RecordSheet({ result, onClose }: { result: Result | null; onClose: () => void }) {
  const full = useQuery({
    queryKey: ["zoho-record", result?.module, result?.id],
    enabled: !!result,
    queryFn: async () => (await api.get<Full>(`/api/zoho/records/${result!.module}/${result!.id}`)).data,
  });
  const rows = Object.entries(full.data?.data ?? {})
    .filter(([k, v]) => !k.startsWith("$") && show(v) !== "")
    .sort(([a], [b]) => a.localeCompare(b));
  return (
    <Sheet open={!!result} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        header={
          <div className="min-w-0">
            <SheetTitle className="truncate text-headline">{result?.title}</SheetTitle>
            <p className="text-caption text-muted-foreground">
              {result?.kind} · Zoho id {result?.id}
            </p>
          </div>
        }
      >
        {full.isError ? (
          <ErrorState message={apiError(full.error)} onRetry={() => full.refetch()} />
        ) : !full.data ? (
          <SkeletonList rows={8} label="Opening" />
        ) : (
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {rows.map(([k, v]) => (
              <div key={k} className="grid gap-0.5 border-b border-border/50 pb-2">
                <dt className="text-caption text-muted-foreground">{label(k)}</dt>
                <dd className="break-words text-callout">{show(v)}</dd>
              </div>
            ))}
          </dl>
        )}
      </SheetContent>
    </Sheet>
  );
}
