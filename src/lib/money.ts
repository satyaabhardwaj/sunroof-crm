/**
 * Money is whole paise everywhere (backend rule). These helpers only parse and format; no maths on gates.
 */
const grouping = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 0 });

/** "1,50,000" | "150000.50" | " ₹ 2,000 " -> paise (integer). Empty, negative or invalid -> null. */
export function rupeesToPaise(text: string): number | null {
  const clean = text.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null;
  const [whole, fraction = ""] = clean.split(".");
  const paise = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
  return Number.isSafeInteger(paise) ? paise : null;
}

/** Paise -> "1,50,000" or "1,50,000.5" (for an input box, no symbol). */
export function formatRupeeInput(paise: number): string {
  return grouping.format(paise / 100);
}

const withPaise = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Paise -> "₹1,50,000", or "₹94,207.80" when there are paise (never one decimal). null/undefined -> "—". */
export function formatMoney(paise: number | null | undefined): string {
  if (paise == null) return "—";
  const r = Math.round(paise) / 100;
  return "₹" + (Number.isInteger(r) ? grouping : withPaise).format(r);
}

/** Paise -> "₹12.5 lakh" / "₹1.2 crore" for summaries. */
export function formatLakh(paise: number | null | undefined): string {
  if (paise == null) return "—";
  const rupees = paise / 100;
  if (rupees >= 1e7) return `₹${(rupees / 1e7).toFixed(2).replace(/\.?0+$/, "")} crore`;
  if (rupees >= 1e5) return `₹${(rupees / 1e5).toFixed(1).replace(/\.0$/, "")} lakh`;
  return formatMoney(paise);
}
