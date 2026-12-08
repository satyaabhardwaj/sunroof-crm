"use client";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { createApiClient, apiError, uploadFile } from "@/lib/api-client";
import { cn } from "@/lib/utils";

/*
 * A lead's files (backend/sales_files.py, 8 Dec 2026): the payment receipt with the closure form's booking money and the
 * photo of where the sunroof goes (Design Discussion), the closure form, and the site layout (any document). Pictures and PDFs
 * only, except the kinds the server says take any document; the server checks what a file really is.
 */

export type DealFile = { id: string; kind: string; name: string; size: number; type: string; at: string; mine: boolean };
type Answer = { files: DealFile[]; limit: number; maxBytes: number; maxBytesFor: Record<string, number>; anyType: string[] };

const api = createApiClient();
const PICTURES_AND_PDFS = "image/*,application/pdf,.heic,.heif";
const url = (dealId: string, id: string) => `/api/sales/files/${encodeURIComponent(dealId)}/${id}`;

export function useDealFiles(dealId: string | null) {
  return useQuery({
    queryKey: ["deal-files", dealId],
    enabled: !!dealId,
    queryFn: async () => (await api.get<Answer>(`/api/sales/files/${encodeURIComponent(dealId!)}`)).data,
  });
}

/** Add, see and remove one kind of file on a lead. `onCount` tells the form how many there are (a needed receipt). */
export function DealFiles({ dealId, kind, label, needed, readOnly, onCount }: { dealId: string; kind: string; label: string; needed?: boolean; readOnly?: boolean; onCount?: (n: number) => void }) {
  const q = useDealFiles(dealId);
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const files = (q.data?.files ?? []).filter((f) => f.kind === kind);
  const limit = q.data?.limit ?? 0;
  const anyType = !!q.data?.anyType.includes(kind); // the layout: any document (the server decides)
  const maxBytes = q.data ? (q.data.maxBytesFor[kind] ?? q.data.maxBytes) : Infinity;

  useEffect(() => onCount?.(files.length), [files.length, onCount]);

  async function add(list: FileList | null) {
    if (!list?.length) return;
    for (const file of Array.from(list)) {
      if (file.size > maxBytes) {
        toast.error(`${file.name}: at most ${Math.round(maxBytes / 1048576)} MB`);
        continue;
      }
      try {
        setProgress(0);
        await uploadFile(`/api/sales/files/${encodeURIComponent(dealId)}`, file, file.type || "application/octet-stream", { kind, name: file.name }, setProgress);
      } catch (e) {
        toast.error(`${file.name}: ${apiError(e)}`);
      }
    }
    setProgress(null);
    if (input.current) input.current.value = "";
    await qc.invalidateQueries({ queryKey: ["deal-files", dealId] });
  }

  async function remove(f: DealFile) {
    try {
      await api.delete(url(dealId, f.id));
      await qc.invalidateQueries({ queryKey: ["deal-files", dealId] });
      toast.success(`${f.name} moved to the bin`);
    } catch (e) {
      toast.error(apiError(e));
    }
  }

  return (
    <div className="grid gap-2">
      <span className="text-footnote font-medium text-muted-foreground">
        {label}
        {needed && !files.length && <span className="text-danger"> · needed</span>}
      </span>
      {!!files.length && (
        <ul className="flex flex-wrap gap-2">
          {files.map((f) => (
            <li key={f.id} className="group relative">
              <a href={url(dealId, f.id)} target="_blank" rel="noopener noreferrer" title={f.name} className="grid size-20 place-items-center overflow-hidden rounded-xl border border-border bg-surface-2">
                {f.type.startsWith("image/") && f.type !== "image/heic" && f.type !== "image/heif" ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a private file from the API, not a static asset
                  <img src={url(dealId, f.id)} alt={f.name} className="size-full object-cover" />
                ) : (
                  <span className="grid justify-items-center gap-1 p-1 text-center text-[10px] text-muted-foreground">
                    <FileText aria-hidden className="size-6" />
                    <span className="line-clamp-2 break-all">{f.name}</span>
                  </span>
                )}
              </a>
              {!readOnly && f.mine && (
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => void remove(f)} className="absolute -right-1.5 -top-1.5 grid size-6 place-items-center rounded-full bg-surface text-muted-foreground shadow-1 hover:text-danger">
                  <X className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && files.length < (limit || Infinity) && (
        <>
          <input ref={input} type="file" accept={anyType ? undefined : PICTURES_AND_PDFS} multiple className="sr-only" aria-label={label} onChange={(e) => void add(e.target.files)} />
          <button
            type="button"
            disabled={progress != null}
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void add(e.dataTransfer.files);
            }}
            className={cn("flex h-12 items-center justify-center gap-2 rounded-xl border border-dashed text-callout transition-colors", needed && !files.length ? "border-danger/50" : "border-border", "hover:bg-surface-2 disabled:opacity-70")}
          >
            <Paperclip aria-hidden className="size-4" />
            {progress != null ? `Uploading… ${Math.round(progress * 100)}%` : files.length ? "Add another" : anyType ? "Choose or drop any document" : "Choose or drop a photo or PDF"}
          </button>
        </>
      )}
      {readOnly && !files.length && <p className="text-footnote text-muted-foreground">None yet.</p>}
    </div>
  );
}
