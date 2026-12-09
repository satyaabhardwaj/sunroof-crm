"use client";
import { lakh, type Row } from "./sales-data";
import type { ColumnFilters } from "./sheet-filter";

/*
 * Closed on the Grip sheet, not in Zoho (owner, 9 Dec 2026: "orders placed Closed in the Pipeline disposition but not
 * Closed in the Zoho disposition: keep them exactly as in the sheet, so that I know which SMs have updated the Grip sheet
 * but not Zoho, and they fill that in here; this is what goes back to Zoho"). The Pipeline disposition stays the sheet's;
 * the Zoho disposition stays Zoho's (or New for a lead only the sheet has). Each sales manager's count opens those leads in
 * the table; moving a lead to Closed there opens the closure form.
 */
export const aheadOfZoho = (r: Row) => r.Pipeline_Disposition === "Closed" && r.Stage !== "Closed";

/** The table's filters that show one sales manager's (or everyone's) leads closed on the sheet and not in Zoho. */
export function aheadFilters(rows: Row[], sm: string | null): ColumnFilters {
  const stages = [...new Set(rows.filter(aheadOfZoho).map((r) => r.Stage || "(Blanks)"))];
  return { ...(sm ? { sm: [sm] } : {}), Pipeline_Disposition: ["Closed"], Stage: stages };
}

export function SheetAhead({ rows, oneSm, onShow }: { rows: Row[]; oneSm?: boolean; onShow: (sm: string | null) => void }) {
  const ahead = rows.filter(aheadOfZoho);
  if (!ahead.length) return null;
  const by = new Map<string, { n: number; value: number }>();
  for (const r of ahead) {
    const x = by.get(r.sm) ?? { n: 0, value: 0 };
    by.set(r.sm, { n: x.n + 1, value: x.value + (Number(r.Value) || 0) });
  }
  const list = [...by.entries()].sort((a, b) => b[1].n - a[1].n);
  const total = ahead.reduce((n, r) => n + (Number(r.Value) || 0), 0);
  return (
    <section aria-label="Closed on the Grip sheet, not in Zoho" className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-callout font-semibold text-amber-950">
          Closed on the Grip sheet, not in Zoho: <span className="tabular">{ahead.length}</span> leads · <span className="tabular">{lakh(total)}</span>
        </h2>
        <button type="button" onClick={() => onShow(null)} className="text-footnote font-semibold text-amber-900 underline underline-offset-2">
          Show them
        </button>
      </div>
      <p className="mt-0.5 text-footnote text-amber-900/80">
        {oneSm
          ? "Marked Closed on the sheet, still open in Zoho. Open each and move it to Closed (the closure form); that is what goes to Zoho."
          : "Who has updated the Grip sheet but not Zoho. Each opens their leads; moving one to Closed opens the closure form, and that is what goes to Zoho."}
      </p>
      {!oneSm && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {list.map(([sm, x]) => (
            <button key={sm} type="button" onClick={() => onShow(sm)} className="rounded-full bg-white px-3 py-1 text-footnote text-amber-950 ring-1 ring-amber-300 hover:bg-amber-100">
              {sm} <span className="tabular font-semibold">{x.n}</span> <span className="tabular text-amber-900/70">· {lakh(x.value)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
