/** Dates shown in India time, the way the team reads them. */
const IST = "Asia/Kolkata";
const dayFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short" });
const dayYearFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit" });
const isoDay = new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" });

/** Today as YYYY-MM-DD in India time. */
export const todayIST = (now = new Date()) => isoDay.format(now);

/** "YYYY-MM-DD" or an ISO time -> "16 Nov" (adds the year when it is not this year). */
export function formatDay(value?: string | null, now = new Date()): string {
  if (!value) return "—";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + "T12:00:00+05:30") : new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return (isoDay.format(d).slice(0, 4) === isoDay.format(now).slice(0, 4) ? dayFmt : dayYearFmt).format(d);
}

export const formatTime = (value?: string | null) => (value ? timeFmt.format(new Date(value)) : "—");

/** "17 Nov, 3:05 pm": the stamp shown at every step (owner, 17 Nov). */
export const formatStamp = (value?: string | null) => (value ? `${formatDay(value)}, ${formatTime(value)}` : "—");

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", then the date. */
export function formatRelative(value?: string | null, now = new Date()): string {
  if (!value) return "";
  const then = new Date(value);
  const s = Math.round((now.getTime() - then.getTime()) / 1000);
  if (Number.isNaN(s)) return "";
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const days = Math.round((Date.parse(todayIST(now)) - Date.parse(todayIST(then))) / 86400000);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return formatDay(value, now);
}

/** Due-date wording for a task: "Overdue · 14 Nov", "Due today", "Due 20 Nov". */
export function dueLabel(due?: string | null, now = new Date()): { text: string; tone: "danger" | "warning" | "neutral" } | null {
  if (!due) return null;
  const today = todayIST(now);
  if (due < today) return { text: `Overdue · ${formatDay(due, now)}`, tone: "danger" };
  if (due === today) return { text: "Due today", tone: "warning" };
  return { text: `Due ${formatDay(due, now)}`, tone: "neutral" };
}
