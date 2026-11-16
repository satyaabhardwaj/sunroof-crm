import type { Order, Visit, Workspace } from "@/types/sunroof";
import { todayIST } from "@/lib/dates";

export type VisitRow = { order: Order; visit: Visit };

const IST_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
export const visitDay = (v: Visit) => IST_DAY.format(new Date(v.start));

/** Every visit this login can see, earliest first. */
export function visitRows(ws: Workspace): VisitRow[] {
  return ws.orders
    .flatMap((order) => (order.visits ?? []).map((visit) => ({ order, visit })))
    .sort((a, b) => a.visit.start.localeCompare(b.visit.start));
}

const OPEN = ["pending", "confirmed", "departed", "arrived", "corrections"];

export function groupVisits(rows: VisitRow[], now = new Date()) {
  const today = todayIST(now);
  return {
    today: rows.filter((r) => OPEN.includes(r.visit.status) && visitDay(r.visit) <= today),
    upcoming: rows.filter((r) => OPEN.includes(r.visit.status) && visitDay(r.visit) > today),
    done: rows.filter((r) => !OPEN.includes(r.visit.status)).reverse(),
  };
}

/** The one next thing to do on a visit, by status. */
export function nextAction(v: Visit, isInstallationManager: boolean): "confirm" | "depart" | "arrive" | "results" | null {
  if (v.status === "pending") return isInstallationManager ? "confirm" : null;
  if (v.status === "confirmed") return "depart";
  if (v.status === "departed") return "arrive";
  if (v.status === "arrived" || v.status === "corrections") return "results";
  return null;
}

/** Address, city and state without repeating a part the address already contains ("…, Pune" + "Pune"). */
export function addressLine(o: Order): string {
  const parts: string[] = [];
  for (const part of [o.shippingAddress, o.city, o.state]) {
    const p = (part ?? "").trim();
    if (p && !parts.some((x) => x.toLowerCase().includes(p.toLowerCase()))) parts.push(p);
  }
  return parts.join(", ") || o.location;
}

export const mapsUrl = (o: Order) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(addressLine(o));
