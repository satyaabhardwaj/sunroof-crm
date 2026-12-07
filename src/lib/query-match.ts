/**
 * The bottom search bar's rule (8 Dec 2026): every word must appear somewhere in the row, in any field, any case.
 *   "mohan"               every Mohan
 *   "mohan chandigarh"    only the Mohans in Chandigarh
 *   "design discussion"   every lead in Design Discussion
 *   "\"price discussion\" pune"   quotes keep words together
 * A word starting with "-" leaves rows out: "mohan -lost".
 */
export type Query = { all: string[]; none: string[] };

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[₹,]/g, "");

export function parseQuery(q: string): Query {
  const all: string[] = [], none: string[] = [];
  for (const m of norm(q).matchAll(/(-?)"([^"]+)"|(-?)(\S+)/g)) {
    const neg = (m[1] || m[3]) === "-", word = (m[2] ?? m[4] ?? "").trim();
    if (word) (neg ? none : all).push(word);
  }
  return { all, none };
}

/** The text of a record to search: every value, nested values too, joined. */
export function textOf(record: unknown): string {
  if (record == null) return "";
  if (typeof record !== "object") return String(record);
  if (Array.isArray(record)) return record.map(textOf).join(" ");
  return Object.values(record as Record<string, unknown>).map(textOf).join(" ");
}

export function matches(text: string, query: Query | string): boolean {
  const q = typeof query === "string" ? parseQuery(query) : query;
  if (!q.all.length && !q.none.length) return true;
  const t = norm(text);
  return q.all.every((w) => t.includes(w)) && !q.none.some((w) => t.includes(w));
}

export const isEmpty = (q: string) => !q.trim();
