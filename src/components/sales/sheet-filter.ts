/*
 * The Master Sheet's column filters, as Google Sheets' filter on the lead header row (owner, 9 Dec 2026: "a filter on the
 * whole line: client name, month of qualification, pipeline disposition, Zoho disposition, value, week of closure, lead
 * source"). A filter hides rows only: the sheet's formulas still count every lead, as in Google. Month of qualification
 * is grouped by month; the Zoho disposition is shown with the sheet's own label ("Design Discussion - Maybe").
 */
export type FilterLead = Record<string, unknown>;
/** Per column key, the values let through; a column with no entry is not filtered. */
export type ColumnFilters = Record<string, string[]>;
export type FilterOption = { value: string; label: string; n: number };

export const BLANK = "(Blanks)";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The value a lead is filtered by in a column (a month key "2026-12" for the date of qualification). */
export function filterValue(lead: FilterLead, key: string, labels: Record<string, string> = {}): string {
  const v = lead[key];
  if (v == null || v === "") return BLANK;
  if (key === "Date_Given") return String(v).slice(0, 7);
  if (key === "Zoho_Disposition") return labels[String(v)] ?? String(v);
  return String(v);
}

function label(key: string, value: string): string {
  if (value === BLANK) return value;
  if (key === "Date_Given" && /^\d{4}-\d{2}$/.test(value)) return `${MONTHS[+value.slice(5) - 1]} ${value.slice(0, 4)}`;
  if (key === "Value" && !isNaN(+value)) return "₹" + Number(value).toLocaleString("en-IN");
  return value;
}

/** A column's values with how many leads have each: months newest first, amounts high to low, the rest A → Z; blanks last. */
export function filterOptions(leads: FilterLead[], key: string, labels: Record<string, string> = {}, choices: string[] = []): FilterOption[] {
  const count = new Map<string, number>();
  // A column with a dropdown lists every choice, even one no lead has yet (0), as the dropdown does.
  for (const c of choices) count.set(c, 0);
  for (const lead of leads) {
    const v = filterValue(lead, key, labels);
    count.set(v, (count.get(v) ?? 0) + 1);
  }
  const order = (a: string, b: string) =>
    key === "Date_Given" ? b.localeCompare(a) : key === "Value" ? Number(b) - Number(a) : a.localeCompare(b, "en", { numeric: true });
  const listed = (v: string) => (choices.includes(v) ? choices.indexOf(v) : choices.length);
  return [...count]
    .sort(([a], [b]) => (a === BLANK ? 1 : b === BLANK ? -1 : listed(a) - listed(b) || order(a, b)))
    .map(([value, n]) => ({ value, label: label(key, value), n }));
}

/** Whether a lead shows under the filters. */
export function passes(lead: FilterLead, filters: ColumnFilters, labels: Record<string, string> = {}): boolean {
  return Object.entries(filters).every(([key, allowed]) => allowed.includes(filterValue(lead, key, labels)));
}
